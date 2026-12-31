import { Command } from "@sincpro/client-framework";
import { OdooSession } from "@sincpro/mobile-odoo/domain/auth";
import { LogoutPendingError } from "@sincpro/mobile-odoo/domain/auth/credentials";
import { configuredServer } from "@sincpro/mobile-odoo/domain/server";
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
    const session = await this.sessions.findById(OdooSession.UUID);
    if (session?.logoutPending) {
      this.odoo.cleanCredentials();
      throw new LogoutPendingError();
    }
    const server = configuredServer(await this.servers.find());
    if (!server) {
      this.odoo.clearServer();
      return null;
    }
    this.odoo.setServer(server);
    this.odoo.cleanCredentials();
    if (
      !session ||
      session.signedOut ||
      !Number.isSafeInteger(session.companyId) ||
      session.companyId <= 0 ||
      !Array.isArray(session.companyIds) ||
      !session.companyIds.includes(session.companyId) ||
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
