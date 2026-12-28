import type { OdooSession } from "@sincpro/mobile-odoo/domain/auth";
import { LogoutPendingError } from "@sincpro/mobile-odoo/domain/auth/credentials";
import {
  type IServer,
  normalizeServer,
} from "@sincpro/mobile-odoo/domain/server";
import {
  CommandDeleteServer,
  CommandLogin,
  CommandLogout,
  CommandRestoreSession,
  CommandSaveServer,
  CommandServerParams,
  odooBoundedContext,
} from "@sincpro/mobile-odoo/services";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";

interface SessionState {
  session: OdooSession | null;
  restoration: "restoring" | "failed" | "ready";
  authIsLoading: boolean;
  authError: string | null;
  serverParams: IServer | null;
  serverIsLoading: boolean;
}

export interface OdooContextValue extends SessionState {
  login(user: string, password: string): Promise<boolean>;
  logout(): Promise<boolean>;
  retryRestore(): Promise<void>;
  setServerParams(server: IServer): Promise<void>;
  deleteServerParams(): Promise<void>;
}

function messageOf(error: unknown) {
  return error instanceof Error
    ? error.message
    : "No se pudo completar la operación.";
}

/** One in-flight transition per provider, including before React commits a state change. */
function createSessionController() {
  const listeners = new Set<() => void>();
  let state: SessionState = {
    session: null,
    restoration: "restoring",
    authIsLoading: false,
    authError: null,
    serverParams: null,
    serverIsLoading: false,
  };
  let started = false;
  let busy = false;
  let logoutPending = false;
  function update(patch: Partial<SessionState>) {
    state = { ...state, ...patch };
    for (const notify of listeners) notify();
  }

  async function restore() {
    if (busy || state.restoration === "ready") return;
    busy = true;
    update({ restoration: "restoring", authError: null });
    try {
      const serverParams = await odooBoundedContext.execute(
        new CommandServerParams(),
      );
      if (logoutPending) {
        await odooBoundedContext.execute(new CommandLogout());
        logoutPending = false;
        update({ serverParams, session: null, restoration: "ready" });
        return;
      }
      const session = await odooBoundedContext.execute(
        new CommandRestoreSession(),
      );
      update({ serverParams, session, restoration: "ready" });
    } catch (error) {
      if (error instanceof LogoutPendingError) logoutPending = true;
      update({ restoration: "failed", authError: messageOf(error) });
    } finally {
      busy = false;
    }
  }

  async function authenticate(
    transition: "login" | "logout",
    run: () => Promise<OdooSession | null>,
  ): Promise<boolean> {
    if (busy || state.restoration !== "ready") return false;
    busy = true;
    update({ authIsLoading: true, authError: null });
    try {
      const session = await run();
      update({ session });
      return true;
    } catch (error) {
      logoutPending = transition === "logout";
      update({
        authError: messageOf(error),
        ...(logoutPending
          ? { session: null, restoration: "failed" as const }
          : {}),
      });
      return false;
    } finally {
      busy = false;
      update({ authIsLoading: false });
    }
  }

  async function changeServer(server: IServer | null) {
    if (busy || state.restoration !== "ready" || state.session)
      throw new Error("No se puede cambiar el servidor durante una sesión.");
    busy = true;
    update({ serverIsLoading: true });
    try {
      if (server)
        await odooBoundedContext.execute(new CommandSaveServer(server));
      else await odooBoundedContext.execute(new CommandDeleteServer());
      update({ serverParams: server, authError: null });
    } finally {
      busy = false;
      update({ serverIsLoading: false });
    }
  }

  return {
    start() {
      if (started) return;
      started = true;
      void restore();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => state,
    actions: {
      retryRestore: restore,
      login: (user: string, password: string) =>
        state.session
          ? Promise.resolve(false)
          : authenticate("login", () =>
              odooBoundedContext.execute(new CommandLogin(user, password)),
            ),
      logout: () =>
        authenticate("logout", async () => {
          await odooBoundedContext.execute(new CommandLogout());
          return null;
        }),
      setServerParams: async (server: IServer) =>
        changeServer(normalizeServer(server)),
      deleteServerParams: () => changeServer(null),
    },
  };
}

const OdooContext = createContext<OdooContextValue | null>(null);

export function OdooProvider({ children }: { children: ReactNode }) {
  const [controller] = useState(createSessionController);
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.snapshot,
    controller.snapshot,
  );
  useEffect(() => controller.start(), [controller]);
  return (
    <OdooContext.Provider value={{ ...state, ...controller.actions }}>
      {children}
    </OdooContext.Provider>
  );
}

export function useOdoo(): OdooContextValue {
  const context = useContext(OdooContext);
  if (!context) throw new Error("useOdoo must be used within OdooProvider");
  return context;
}
