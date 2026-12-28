import type { OdooClient } from "@sincpro/mobile-odoo/infrastructure/OdooClient";

class AuthAdapterImpl {
  async login(
    user: string,
    pass: string,
    client: Pick<OdooClient, "setUser" | "authenticate">,
  ): Promise<number> {
    client.setUser(user, pass);
    return await client.authenticate();
  }
}

export const AuthAdapter = new AuthAdapterImpl();
