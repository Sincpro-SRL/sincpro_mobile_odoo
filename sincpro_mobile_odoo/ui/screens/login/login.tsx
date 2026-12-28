import { useOdoo } from "@sincpro/mobile-odoo/entrypoints/ui/context";
import { LoginForm } from "@sincpro/mobile-odoo/ui/components/organisms";
import AuthFormView from "@sincpro/mobile-ui/views/AuthFormView";

import type { AuthLayout } from "../authLayout";

export interface LoginScreenProps extends AuthLayout {
  onConfigureServer: () => void;
  onResetAccount?: () => void;
}

export function LoginScreen({
  onConfigureServer,
  onResetAccount,
  ...layout
}: LoginScreenProps) {
  const { login, authIsLoading, authError, serverParams } = useOdoo();
  return (
    <AuthFormView
      {...layout}
      description="Usa tu usuario y contraseña de Odoo."
      FormNode={
        <LoginForm
          configureServer={onConfigureServer}
          disabled={!serverParams}
          error={authError ?? undefined}
          isLoading={authIsLoading}
          onLogin={({ email, password }) => login(email, password)}
          onResetAccount={onResetAccount}
        />
      }
      keyboardFormProps={{
        stickyFooterHeight: 168,
        ...layout.keyboardFormProps,
      }}
      title="Ingresa a tu cuenta"
    />
  );
}
