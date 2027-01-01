import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import {
  IsString,
  Length,
  Matches,
  Min,
  IsOptional,
  IsInt,
  IsIn,
} from "class-validator";
import {
  Collection,
  Position,
  analyse,
  collection,
  collectionHash,
  explain,
  model,
  remaining,
} from "./evidence";

export class Login {
  @IsIn(["curator", "examiner", "historian"]) name!: string;
  @IsString() @Length(8, 120) password!: string;
}

export class Command {
  @Matches(/^[A-Za-z0-9_-]{1,80}$/) key!: string;
  @IsInt() @Min(0) version!: number;
  @IsIn(["open", "authorise", "record", "revise", "submit", "publish"])
  action!: string;
  @IsOptional() @IsString() test?: string;
  @IsOptional() @IsIn(["yes", "no", "blank"]) answer?: string;
  @IsOptional() @IsString() reason?: string;
}

export class CheckDto {
  @IsString() @Length(1, 200) key!: string;
}

export type State = Position & {
  phase: string;
  version: number;
  pending: string;
  collectionHash?: string;
  collection?: Collection;
};

export function opening(
  col: Collection = collection,
  hash: string = collectionHash,
): State {
  return {
    phase: "Sealed",
    version: 0,
    pending: "",
    budget: col.budget,
    readings: [],
    collectionHash: hash,
    collection: structuredClone(col),
  };
}

export function validateCommandPayload(c: Command): void {
  const hasTest = c.test !== undefined;
  const hasAnswer = c.answer !== undefined;
  const hasReason = c.reason !== undefined;

  switch (c.action) {
    case "open":
    case "submit":
    case "publish":
      if (hasTest || hasAnswer || hasReason) {
        throw new BadRequestException(
          `Action '${c.action}' does not accept test, answer, or reason`,
        );
      }
      break;
    case "authorise":
      if (!c.test || hasAnswer || hasReason) {
        throw new BadRequestException(
          "Action 'authorise' requires test and forbids answer and reason",
        );
      }
      break;
    case "record":
      if (!c.test || !c.answer || hasReason) {
        throw new BadRequestException(
          "Action 'record' requires test and answer and forbids reason",
        );
      }
      break;
    case "revise":
      if (!c.test || !c.answer || !c.reason?.trim()) {
        throw new BadRequestException(
          "Action 'revise' requires test, answer, and a non-empty reason",
        );
      }
      if (c.answer !== "yes" && c.answer !== "no") {
        throw new BadRequestException(
          "Action 'revise' only accepts yes or no as the new answer",
        );
      }
      break;
    default:
      throw new BadRequestException(`Unknown action '${c.action}'`);
  }
}

export function decide(before: State, c: Command, actor: string): State {
  const role =
    c.action === "record" || c.action === "revise"
      ? "examiner"
      : c.action === "publish"
        ? "historian"
        : "curator";
  if (actor !== role)
    throw new ForbiddenException("Role not permitted for action");
  validateCommandPayload(c);
  if (c.version !== before.version)
    throw new ConflictException("Version conflict");

  const s = structuredClone(before);
  const col = s.collection ?? collection;
  if (!s.collection) {
    s.collection = structuredClone(col);
    s.collectionHash = collectionHash;
  }

  if (s.phase === "Sealed" && c.action === "open") {
    s.phase = "Study";
  } else if (s.phase === "Study" && c.action === "authorise") {
    if (s.pending)
      throw new ConflictException("An inspection is already pending");
    if (analyse(s.readings, col, model).verdict === "Conflict") {
      throw new ConflictException(
        "New authorisations are suspended while the folio is in Conflict",
      );
    }
    const t = remaining(s, col).find((x) => x.id === c.test);
    if (!t) throw new BadRequestException("Inspection unavailable");
    s.pending = t.id;
    s.budget -= t.cost;
    s.phase = "Pending";
  } else if (s.phase === "Pending" && c.action === "record") {
    if (!c.answer || c.test !== s.pending) {
      throw new BadRequestException("Check pending inspection");
    }
    if (c.answer === "blank" && s.readings.some((r) => r.answer === "blank")) {
      throw new BadRequestException(
        "At most one blank reading is permitted per folio",
      );
    }
    s.readings.push({ test: s.pending, answer: c.answer, revision: 1 });
    s.pending = "";
    s.phase = "Study";
  } else if (s.phase === "Study" && c.action === "revise") {
    const r = s.readings.find((x) => x.test === c.test);
    if (!r) throw new BadRequestException("Reading not found");
    if (r.answer === "blank") {
      throw new BadRequestException("Blank readings cannot be revised");
    }
    if (c.answer === r.answer) {
      throw new BadRequestException("Revision must change the answer");
    }
    r.answer = c.answer!;
    r.revision++;
    r.reason = c.reason!.trim();
  } else if (c.action === "submit" && s.phase === "Study") {
    s.phase = "Review";
  } else if (c.action === "publish" && s.phase === "Review") {
    s.phase = "Published";
  } else {
    throw new ConflictException("Action unavailable");
  }

  s.version++;
  return s;
}

export function view(s: State, folioId?: string) {
  const col = s.collection ?? collection;
  const usedIds = new Set(s.readings.map((r) => r.test));
  if (s.pending) usedIds.add(s.pending);
  const consumedPatches = [
    ...new Set(
      col.tests.filter((t) => usedIds.has(t.id)).flatMap((t) => t.patches),
    ),
  ];
  const finding = analyse(s.readings, col, model, {
    folioId,
    version: s.version,
    collectionHash: s.collectionHash ?? collectionHash,
  });
  const explanation = explain(s.readings, col, model);
  return {
    ...s,
    consumedPatches,
    available: remaining(s, col).map((t) => t.id),
    finding,
    explanation,
  };
}
