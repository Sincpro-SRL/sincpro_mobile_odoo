import { Command } from "@sincpro/client-framework";
import { DomainUserError } from "@sincpro/mobile/exceptions";
import { OdooSession } from "@sincpro/mobile-odoo/domain/auth";
import {
  Feature,
  odooBoundedContext,
} from "@sincpro/mobile-odoo/infrastructure/framework";

export class CommandDeleteServer extends Command<void> {}

/** Forgets the Odoo server kept. */
@odooBoundedContext.feature(CommandDeleteServer)
export class DeleteServer extends Feature<CommandDeleteServer, void> {
  async execute(): Promise<void> {
    if (await this.sessions.findById(OdooSession.UUID))
      throw new DomainUserError(
        "Cierra la sesión antes de cambiar de servidor.",
      );
    await this.servers.delete();
    this.odoo.clearServer();
    this.logger.info("Odoo server deleted");
  }
}
