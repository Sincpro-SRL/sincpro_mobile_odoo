import type AuthFormView from "@sincpro/mobile-ui/views/AuthFormView";
import type { ComponentProps } from "react";
export type AuthLayout = Pick<
  ComponentProps<typeof AuthFormView>,
  "logoSource" | "background" | "onBack" | "edges" | "keyboardFormProps"
>;
