import { MigrationInterface, QueryRunner } from "typeorm";

export class InitSchema1700000000000 implements MigrationInterface {
  name = "InitSchema1700000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS folio (
        id varchar PRIMARY KEY,
        state text NOT NULL
      );
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS decision (
        seq serial PRIMARY KEY,
        folio varchar NOT NULL REFERENCES folio(id),
        version integer NOT NULL CHECK (version >= 1),
        actor varchar NOT NULL,
        key varchar NOT NULL,
        command text NOT NULL,
        snapshot text NOT NULL,
        response text,
        "collectionHash" varchar,
        "modelVersion" varchar,
        at varchar NOT NULL,
        UNIQUE(folio, version),
        UNIQUE(folio, key)
      );
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_decision_folio_version ON decision (folio, version);
    `);
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION prevent_decision_mutation()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'Decision journal is append-only; % is not permitted', TG_OP;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS decision_immutable ON decision;
      CREATE TRIGGER decision_immutable
      BEFORE UPDATE OR DELETE ON decision
      FOR EACH ROW EXECUTE FUNCTION prevent_decision_mutation();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS decision_immutable ON decision;`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS prevent_decision_mutation();`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS decision;`);
    await queryRunner.query(`DROP TABLE IF EXISTS folio;`);
  }
}
