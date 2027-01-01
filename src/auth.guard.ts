import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";

export const JWT_SECRET =
  process.env.JWT_SECRET || randomBytes(48).toString("hex");

if (
  process.env.DATABASE_URL &&
  (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
) {
  throw new Error("Set a shared signing key (JWT_SECRET >= 32 chars)");
}

export const AUTH_CLAIMS = { issuer: "palimpsest", audience: "console" };

@Injectable()
export class SessionGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    try {
      const token = (req.headers.authorization || "").replace(/^Bearer /, "");
      const payload = jwt.verify(token, JWT_SECRET, {
        ...AUTH_CLAIMS,
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
      req.actor = payload.sub;
    } catch {
      throw new UnauthorizedException("Invalid or expired session");
    }
    if (req.params?.id && !/^[a-z0-9-]{1,40}$/.test(req.params.id)) {
      throw new BadRequestException("Invalid folio identifier");
    }
    return true;
  }
}
