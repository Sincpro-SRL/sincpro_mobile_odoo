import { apiOf, operation } from "@sincpro/client-framework";
import { defineAppShell } from "@sincpro/mobile";
import { composeOperations } from "@sincpro/mobile/operations";
import {
  getOdooClient,
  LoginScreen,
  odooBoundedContext,
  odooModule,
  OdooProvider,
  ProfileScreen,
  ResetAccountScreen,
  ServerScreen,
  type SessionCredentials,
  SettingsScreen,
  useOdoo,
} from "@sincpro/mobile-odoo";
import { OdooLoggedInEvent } from "@sincpro/mobile-odoo/domain/events";
import { odooOperation } from "@sincpro/mobile-odoo/operations";

export const shell = defineAppShell({
  domains: [odooModule],
  providers: [OdooProvider],
});
export const loginEvent = OdooLoggedInEvent.eventName;
export function Screens({ back }: { back: () => void }) {
  const { session } = useOdoo();
  // @ts-expect-error passwords are not profile fields
  void session?.password;
  return (
    <>
      <LoginScreen onConfigureServer={back} />
      <ProfileScreen onBack={back} onDatabase={back} onSettings={back} />
      <SettingsScreen onBack={back} />
      <ServerScreen onBack={back} />
      <ResetAccountScreen
        onBack={back}
        onRequestReset={async (email) => {
          void email;
        }}
      />
    </>
  );
}
const customer = operation<{ id: number }, string>({
  identity: "sales.Customer",
  role: "get",
  query: true,
  entities: ["Customer"],
  targets: {},
});
const client = getOdooClient();
export async function customerContract() {
  const provider = odooOperation(client, customer, {
    model: "res.partner",
    method: "display_name_for_mobile",
    request: ({ id }) => ({ args: [[id]] }),
    decode: (value) => {
      if (typeof value !== "string") throw new TypeError();
      return value;
    },
  });
  const api = apiOf({ customer }, composeOperations([provider]));
  const name: Promise<string> = api.customer({ id: 7 });
  // @ts-expect-error numeric IDs only
  api.customer({ id: "7" });
  odooOperation(client, customer, {
    model: "res.partner",
    method: "display_name_for_mobile",
    request: () => ({}),
    // @ts-expect-error decoder must satisfy the operation result
    decode: () => 3,
  });
  return name;
}
export async function rpcContract(
  database: string,
  user: string,
  password: string,
) {
  const uid: number | false = await client.call("common", "login", [
    database,
    user,
    password,
  ]);
  // @ts-expect-error login is not part of the object service
  await client.call("object", "login", [database, user, password]);
  // @ts-expect-error version never takes a database
  await client.call("common", "version", ["db"]);
  return uid;
}

export function configureCredentials(credentials: SessionCredentials) {
  odooBoundedContext.addDependency("credentials", credentials, {
    replaces: odooBoundedContext.deps.credentials,
  });
}
