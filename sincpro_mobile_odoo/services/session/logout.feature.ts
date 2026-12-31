import { Command } from "@sincpro/client-framework";
import { newEvent } from "@sincpro/mobile/domain/events";
import { OdooSession } from "@sincpro/mobile-odoo/domain/auth";
import { OdooLoggedOutEvent } from "@sincpro/mobile-odoo/domain/events";
import {
  Feature,
  odooBoundedContext,
} from "@sincpro/mobile-odoo/infrastructure/framework";
export class CommandLogout extends Command<void> {}

/**
 * Signs the person out:
 * 1. The app's session ends: session work stops and the local data stays with its owner. The server
 *    configuration is kept.
 * Final: `OdooLoggedOutEvent` tells the app — and the handler repeats the cleanup idempotently
 *    (`OnOdooLoggedOut` executes `CommandForgetOdooUser`).
 */
@odooBoundedContext.feature(CommandLogout)
export class Logout extends Feature<CommandLogout, void> {
  async execute(): Promise<void> {
    this.odoo.cleanCredentials();
    const session = await this.sessions.findById(OdooSession.UUID);
    if (!session || session.signedOut) {
      await this.credentials.clear();
      return;
    }
    // Persist the confirmed intent before touching either store. A restart must
    // never reopen the profile if both cleanup operations were interrupted.
    const failures: unknown[] = [];
    if (!session.logoutPending) {
      session.logoutPending = true;
      try {
        await this.sessions.save(session);
      } catch (error) {
        failures.push(error);
      }
    }
    try {
      await this.credentials.clear();
    } catch (error) {
      failures.push(error);
    }
    try {
      await this.appSession.unauthenticateSession(false);
    } catch (error) {
      failures.push(error);
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1)
      throw new AggregateError(
        failures,
        "No se pudo completar el cierre de sesión.",
      );
    session.signedOut = true;
    session.logoutPending = false;
    await this.sessions.save(session);
    const { uid } = session;
    await this.publisher.publish(newEvent(OdooLoggedOutEvent, { uid }));
    this.logger.info("Signed out of Odoo", { uid });
  }
}
