import { Command } from "@sincpro/client-framework";
import { DomainUserError } from "@sincpro/mobile/exceptions";
import { OdooSession } from "@sincpro/mobile-odoo/domain/auth";
import {
  configuredServer,
  type IServer,
  normalizeServer,
} from "@sincpro/mobile-odoo/domain/server";
import {
  Feature,
  odooBoundedContext,
} from "@sincpro/mobile-odoo/infrastructure/framework";

export class CommandSaveServer extends Command<void> {
  constructor(readonly server: IServer) {
    super();
  }
}

/** Keeps the Odoo server the app talks to — replacing the one kept — and points the client at it. */
@odooBoundedContext.feature(CommandSaveServer)
export class SaveServer extends Feature<CommandSaveServer, void> {
  async execute(command: CommandSaveServer): Promise<void> {
    const server = normalizeServer(command.server);
    const session = await this.sessions.findById(OdooSession.UUID);
    if (
      session &&
      (configuredServer(await this.servers.find()) ||
        session.db !== server.database ||
        (session.server && session.server !== server.server))
    )
      throw new DomainUserError(
        "El dispositivo conserva datos asociados al servidor actual.",
      );
    await this.servers.update(server);
    this.odoo.setServer(server);
    this.span.set({ "odoo.database": command.server.database });
    this.logger.info("Odoo server saved");
  }
}
