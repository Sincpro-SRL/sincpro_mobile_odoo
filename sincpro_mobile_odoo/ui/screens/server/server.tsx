import {
  DomainUserError,
  DomainValidationError,
} from "@sincpro/mobile/exceptions";
import {
  type IServer,
  normalizeServer,
} from "@sincpro/mobile-odoo/domain/server";
import { useOdoo } from "@sincpro/mobile-odoo/entrypoints/ui/context";
import ServerConfigForm from "@sincpro/mobile-odoo/ui/components/organisms/ServerConfigForm";
import { useToast } from "@sincpro/mobile-ui/Feedback";
import AuthFormView from "@sincpro/mobile-ui/views/AuthFormView";

import type { AuthLayout } from "../authLayout";

export interface ServerScreenProps extends AuthLayout {
  onSaved?: (server: IServer) => void;
}

export default function ServerScreen({
  onSaved,
  ...layout
}: ServerScreenProps) {
  const toast = useToast();
  const { setServerParams, serverParams } = useOdoo();

  async function onSubmit(data: IServer) {
    let server: IServer;
    try {
      server = normalizeServer(data);
      await setServerParams(server);
    } catch (error) {
      const message =
        error instanceof DomainUserError ||
        error instanceof DomainValidationError
          ? error.message
          : "No se pudo guardar la configuración del servidor";
      toast.danger(message, {
        title: "Error",
      });
      return;
    }
    toast.success("Configuración guardada");
    if (onSaved) onSaved(server);
    else layout.onBack?.();
  }

  return (
    <AuthFormView
      {...layout}
      description="Indica la dirección de Odoo y la base de datos."
      FormNode={
        <ServerConfigForm onSubmit={onSubmit} serverParams={serverParams} />
      }
      keyboardFormProps={{
        stickyFooterHeight: 52,
        ...layout.keyboardFormProps,
      }}
      title="Configura el servidor"
    />
  );
}
