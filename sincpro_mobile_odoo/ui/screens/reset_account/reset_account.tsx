import { ResetAccount } from "@sincpro/mobile-odoo/ui/components/organisms";
import AuthFormView from "@sincpro/mobile-ui/views/AuthFormView";

import type { AuthLayout } from "../authLayout";
export interface ResetAccountScreenProps extends AuthLayout {
  onRequestReset: (email: string) => Promise<void>;
}
export function ResetAccountScreen({
  onRequestReset,
  ...layout
}: ResetAccountScreenProps) {
  return (
    <AuthFormView
      {...layout}
      FormNode={
        <ResetAccount onBack={layout.onBack} onRequestReset={onRequestReset} />
      }
      keyboardFormProps={{
        stickyFooterHeight: 74,
        ...layout.keyboardFormProps,
      }}
      title="Restablecer cuenta"
    />
  );
}
