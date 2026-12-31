import { defineAppShell } from "@sincpro/mobile";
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
const client = getOdooClient();
export async function customerName(
  id: number,
  signal?: AbortSignal,
): Promise<string> {
  const rows = await client.callModel<unknown>(
    "res.partner",
    "read",
    [[id]],
    { fields: ["name"] },
    {},
    signal,
  );
  if (!Array.isArray(rows) || typeof rows[0]?.name !== "string")
    throw new TypeError();
  return rows[0].name;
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
