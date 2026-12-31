import { Command } from "@sincpro/client-framework";
import { newEvent } from "@sincpro/mobile/domain/events";
import { DomainValidationError } from "@sincpro/mobile/exceptions";
import {
  type IUserProfileDTO,
  OdooSession,
} from "@sincpro/mobile-odoo/domain/auth";
import { LogoutPendingError } from "@sincpro/mobile-odoo/domain/auth/credentials";
import { OdooLoggedInEvent } from "@sincpro/mobile-odoo/domain/events";
import { normalizeServer } from "@sincpro/mobile-odoo/domain/server";
import {
  Feature,
  odooBoundedContext,
} from "@sincpro/mobile-odoo/infrastructure/framework";

export class CommandLogin extends Command<OdooSession> {
  readonly #password: string;
  constructor(
    readonly user: string,
    password: string,
  ) {
    super();
    this.#password = password;
  }
  get password() {
    return this.#password;
  }
}

@odooBoundedContext.feature(CommandLogin)
export class Login extends Feature<CommandLogin, OdooSession> {
  async execute(command: CommandLogin): Promise<OdooSession> {
    const previous = await this.sessions.findById(OdooSession.UUID);
    if (previous?.logoutPending) throw new LogoutPendingError();
    if (previous && !previous.server && previous.user !== command.user)
      throw new DomainValidationError(
        "Vuelve a ingresar con la cuenta original de este dispositivo.",
      );
    const saved = await this.servers.find();
    if (!saved)
      throw new DomainValidationError(
        "Configura el servidor antes de iniciar sesión.",
      );
    const server = normalizeServer(saved);
    this.odoo.setServer(server);
    try {
      const uid = await this.accounts.login(
        command.user,
        command.password,
        this.odoo,
      );
      if (
        previous &&
        (previous.uid !== uid ||
          previous.db !== server.database ||
          (previous.server && previous.server !== server.server))
      )
        throw new DomainValidationError(
          "Este dispositivo conserva datos de otra cuenta. Ingresa con la cuenta original.",
        );
      const profile = await this.profiles.getProfile(uid, this.odoo);
      if (
        previous &&
        (!Number.isSafeInteger(previous.companyId) ||
          previous.companyId <= 0 ||
          previous.companyId !== profile.company_id[0])
      )
        throw new DomainValidationError(
          "Los datos locales pertenecen a otra empresa.",
        );
      this.odoo.setUserContext(
        profile.company_id[0],
        profile.company_ids,
        profile.lang || false,
      );
      const session = this.profile(
        command.user,
        uid,
        profile,
        server.server,
        server.database,
      );
      await this.credentials.save(session, command.password);
      try {
        await this.sessions.save(session);
      } catch (error) {
        await this.credentials.clear();
        throw error;
      }
      this.span.set({ "odoo.uid": uid, "odoo.company_id": session.companyId });
      try {
        await this.appSession.authenticateSession();
        await this.announce(session);
      } catch (error) {
        try {
          await this.appSession.unauthenticateSession(false);
        } finally {
          try {
            if (!previous) await this.sessions.clear();
          } finally {
            await this.credentials.clear();
          }
        }
        throw error;
      }
      return session;
    } catch (error) {
      this.odoo.cleanCredentials();
      throw error;
    }
  }

  private profile(
    user: string,
    uid: number,
    profile: IUserProfileDTO,
    server: string,
    db: string,
  ): OdooSession {
    return OdooSession.obj<OdooSession>({
      uid,
      server,
      db,
      user,
      companyId: profile.company_id[0],
      companyIds: profile.company_ids,
      email: profile.email,
      name: profile.name,
      tz: profile.tz,
      phone: profile.phone,
      mobile: profile.mobile,
      street: profile.street,
      street2: profile.street2,
      city: profile.city,
      zip: profile.zip,
      countryId: profile.countryId,
      vat: profile.vat,
      lang: profile.lang,
    });
  }

  /** Tells the app who signed in — never the password. */
  private async announce(session: OdooSession): Promise<void> {
    await this.publisher.publish(
      newEvent(OdooLoggedInEvent, {
        uid: session.uid,
        user: session.user,
        db: session.db,
        userName: session.name,
        email: session.email,
        companyId: session.companyId,
        companyIds: session.companyIds,
      }),
    );
  }
}
