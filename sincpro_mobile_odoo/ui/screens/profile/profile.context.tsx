import type { LogLayer } from "@sincpro/client-framework";
import { useCommon } from "@sincpro/mobile/entrypoints/ui/common_provider";
import { useOdoo } from "@sincpro/mobile-odoo/entrypoints/ui/context";
import { requestConfirmation } from "@sincpro/mobile-ui/Dialog";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useMemo,
} from "react";

interface IProfileContext {
  session: ReturnType<typeof useOdoo>["session"];
  authIsLoading: boolean;
  debugMode: boolean;
  logLayers: Record<LogLayer, boolean>;
  setLogLayerEnabled: (layer: LogLayer, enabled: boolean) => Promise<void>;
  resetLogLayers: () => Promise<void>;
  handleLogout: () => Promise<void>;
  toggleDebugMode: () => Promise<void>;
}

const ProfileContext = createContext<IProfileContext | null>(null);

interface ProfileProviderProps {
  children: ReactNode;
}

export function ProfileProvider({ children }: ProfileProviderProps) {
  const { session, authIsLoading, logout } = useOdoo();
  const {
    debugMode,
    toggleDebugMode,
    logLayers,
    setLogLayerEnabled,
    resetLogLayers,
  } = useCommon();

  const handleLogout = useCallback(async () => {
    const confirmed = await requestConfirmation({
      title: "Cerrar sesión",
      message:
        "Los cambios sin enviar se conservarán en este dispositivo. Para continuar, vuelve a ingresar con la misma cuenta. ¿Cerrar sesión?",
      confirmText: "Cerrar sesión",
      cancelText: "Cancelar",
      destructive: false,
    });
    if (confirmed) await logout();
  }, [logout]);

  const value = useMemo<IProfileContext>(
    () => ({
      session,
      authIsLoading,
      debugMode,
      logLayers,
      setLogLayerEnabled,
      resetLogLayers,
      handleLogout,
      toggleDebugMode,
    }),
    [
      session,
      authIsLoading,
      debugMode,
      logLayers,
      setLogLayerEnabled,
      resetLogLayers,
      handleLogout,
      toggleDebugMode,
    ],
  );

  return (
    <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
  );
}

export function useProfile(): IProfileContext {
  const context = useContext(ProfileContext);
  if (!context) {
    throw new Error("useProfile must be used within ProfileProvider");
  }
  return context;
}
