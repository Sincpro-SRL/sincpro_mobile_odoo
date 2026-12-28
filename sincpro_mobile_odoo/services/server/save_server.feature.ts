import { Command } from "@sincpro/client-framework";
import { DomainUserError } from "@sincpro/mobile/exceptions";
import { OdooSession } from "@sincpro/mobile-odoo/domain/auth";
import {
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
    if (await this.sessions.findById(OdooSession.UUID))
      throw new DomainUserError(
        "Cierra la sesión antes de cambiar de servidor.",
      );
    const server = normalizeServer(command.server);
    await this.servers.update(server);
    this.odoo.setServer(server);
    this.span.set({ "odoo.database": command.server.database });
    this.logger.info("Odoo server saved");
  }
}
