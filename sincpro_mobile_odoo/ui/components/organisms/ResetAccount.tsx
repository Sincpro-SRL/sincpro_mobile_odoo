import { Actions } from "@sincpro/mobile-ui/Actions";
import { Form } from "@sincpro/mobile-ui/Form";
import { Typography } from "@sincpro/mobile-ui/Typography";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { View } from "react-native";

export interface ResetAccountProps {
  onRequestReset: (email: string) => Promise<void>;
  onBack?: () => void;
}

export default function ResetAccount({
  onRequestReset,
  onBack,
}: ResetAccountProps) {
  const {
    control,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm({ defaultValues: { email: "" } });
  const [status, setStatus] = useState<"idle" | "failed" | "sent">("idle");
  const submit = handleSubmit(async ({ email }) => {
    setStatus("idle");
    try {
      await onRequestReset(email.trim());
    } catch {
      setStatus("failed");
      return;
    }
    setStatus("sent");
  });
  if (status === "sent")
    return (
      <View>
        <Typography.Text className="mb-4" variant="body">
          Si el correo corresponde a una cuenta, recibirás instrucciones para
          restablecerla.
        </Typography.Text>
        {onBack && (
          <Actions.Button
            onPress={onBack}
            title="Volver al acceso"
            variant="cta"
          />
        )}
      </View>
    );
  return (
    <View>
      <Controller
        control={control}
        name="email"
        render={({ field, fieldState }) => (
          <Form.Input
            autoCapitalize="none"
            editable={!isSubmitting}
            error={fieldState.error?.message}
            keyboardType="email-address"
            label="Correo"
            look="outline"
            onBlur={field.onBlur}
            onChangeText={field.onChange}
            value={field.value}
          />
        )}
        rules={{
          validate: (value) =>
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ||
            "Ingresa un correo válido",
        }}
      />
      {status === "failed" && (
        <Typography.Text className="text-danger">
          No se pudo enviar la solicitud. Inténtalo nuevamente.
        </Typography.Text>
      )}
      <Actions.Button
        disabled={isSubmitting}
        loading={isSubmitting}
        onPress={submit}
        title="Restablecer"
        variant="cta"
      />
    </View>
  );
}
