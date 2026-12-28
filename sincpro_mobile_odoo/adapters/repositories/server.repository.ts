import { DBCursor } from "@sincpro/mobile/infrastructure/database";
import { EOdooRepository } from "@sincpro/mobile-odoo/domain/repository";
import type { IServer } from "@sincpro/mobile-odoo/domain/server";
import { DATABASE_TABLES } from "@sincpro/mobile-odoo/entrypoints/db/migrations";

export const ServerRepository = {
  name: EOdooRepository.SERVER,
  table: DATABASE_TABLES.SERVERS,
  async update(server: IServer): Promise<void> {
    await DBCursor.transaction(async () => {
      await this.delete();
      await DBCursor.mutateDatabase(
        `INSERT INTO ${this.table} (server, database) VALUES (?, ?)`,
        server.server,
        server.database,
      );
    });
  },
  async find(): Promise<IServer | null> {
    return DBCursor.getFirstAsync<IServer>(
      `SELECT server, database FROM ${this.table} LIMIT 1`,
    );
  },
  async delete(): Promise<void> {
    await DBCursor.mutateDatabase(`DELETE FROM ${this.table}`);
  },
};
