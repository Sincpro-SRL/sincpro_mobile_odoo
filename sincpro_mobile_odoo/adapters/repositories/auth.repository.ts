import { DBCursor } from "@sincpro/mobile/infrastructure/database";
import { OdooSession } from "@sincpro/mobile-odoo/domain/auth";
import { EOdooRepository } from "@sincpro/mobile-odoo/domain/repository";
import { DATABASE_TABLES } from "@sincpro/mobile-odoo/entrypoints/db/migrations";

export const AuthRepository = {
  name: EOdooRepository.AUTH,
  table: DATABASE_TABLES.AUTH,

  async save(session: OdooSession): Promise<void> {
    await DBCursor.mutateDatabase(
      `INSERT OR REPLACE INTO ${this.table} (uuid, data, uid, user, db)
       VALUES (?, json_remove(?, '$.password'), ?, ?, ?)`,
      OdooSession.UUID,
      session.asJSON(),
      session.uid,
      session.user,
      session.db,
    );
  },
  async findById(uuid: string): Promise<OdooSession | null> {
    const row = await DBCursor.getFirstAsync<{ data: string }>(
      `SELECT data FROM ${this.table} WHERE uuid = ?`,
      uuid,
    );
    return row ? OdooSession.fromJSON<OdooSession>(row.data) : null;
  },
  async clear(): Promise<void> {
    await DBCursor.mutateDatabase(`DELETE FROM ${this.table}`);
  },
};
