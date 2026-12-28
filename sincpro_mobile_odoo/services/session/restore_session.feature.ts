import { Command } from "@sincpro/client-framework";
import { OdooSession } from "@sincpro/mobile-odoo/domain/auth";
import { normalizeServer } from "@sincpro/mobile-odoo/domain/server";
import {
  Feature,
  odooBoundedContext,
} from "@sincpro/mobile-odoo/infrastructure/framework";

export class CommandRestoreSession extends Command<OdooSession | null> {}

/** Restore local state without contacting Odoo. A credential belongs to one server and account. */
@odooBoundedContext.feature(CommandRestoreSession)
export class RestoreSession extends Feature<
  CommandRestoreSession,
  OdooSession | null
> {
  async execute(): Promise<OdooSession | null> {
    const saved = await this.servers.find();
    if (!saved) {
      this.odoo.clearServer();
      return null;
    }
    const server = normalizeServer(saved);
    this.odoo.setServer(server);
    this.odoo.cleanCredentials();
    const session = await this.sessions.findById(OdooSession.UUID);
    if (
      !session ||
      session.server !== server.server ||
      session.db !== server.database
    )
      return null;
    const password = await this.credentials.read(session);
    if (!password) return null;
    this.odoo.setUser(session.user, password, session.uid);
    this.odoo.setUserContext(
      session.companyId,
      session.companyIds,
      session.lang || false,
    );
    try {
      await this.appSession.restoreSession();
    } catch (error) {
      this.odoo.cleanCredentials();
      await this.appSession.unauthenticateSession(false);
      throw error;
    }
    this.logger.info("Odoo session restored", { uid: session.uid });
    return session;
  }
}
