import { LoginFormValues } from "@sincpro/mobile-odoo/domain/auth";
import { Actions } from "@sincpro/mobile-ui/Actions";
import { Feedback } from "@sincpro/mobile-ui/Feedback";
import { Form } from "@sincpro/mobile-ui/Form";
import { Typography } from "@sincpro/mobile-ui/Typography";
import { Controller, useForm } from "react-hook-form";
import { TouchableOpacity, View } from "react-native";

export interface LoginFormProps {
  onLogin: (data: LoginFormValues) => void;
  configureServer: () => void;
  onResetAccount?: () => void;
  isLoading: boolean;
  error?: string;
  disabled?: boolean;
}

function LoginForm({
  onLogin,
  error,
  onResetAccount,
  configureServer,
  disabled = false,
  isLoading,
}: LoginFormProps) {
  const fieldsDisabled = disabled;
  const inputState = {
    editable: !fieldsDisabled && !isLoading,
    accessibilityState: { disabled: fieldsDisabled || isLoading },
  };
  const form = useForm<LoginFormValues>({
    mode: "onTouched",
    defaultValues: {
      email: "",
      password: "",
    },
  });

  function renderError() {
    if (!error || fieldsDisabled) {
      return null;
    }

    return (
      <Typography.Text className="text-danger mb-2" variant="bodySmall">
        {error}
      </Typography.Text>
    );
  }

  return (
    <View>
      {fieldsDisabled && (
        <Feedback.Banner
          className="mb-4"
          message="Configura el servidor para habilitar el acceso a tu cuenta."
          title="Servidor no configurado"
          tone="info"
        />
      )}
      <View
        className={fieldsDisabled ? "opacity-50" : undefined}
        pointerEvents={fieldsDisabled ? "none" : "auto"}
      >
        <Controller
          control={form.control}
          disabled={fieldsDisabled}
          name="email"
          render={({ field: { onChange, onBlur, value }, fieldState }) => (
            <Form.Input
              {...inputState}
              autoCapitalize="none"
              autoComplete="off"
              error={fieldsDisabled ? undefined : fieldState.error?.message}
              importantForAutofill="no"
              label="Usuario"
              look="outline"
              onBlur={onBlur}
              onChangeText={onChange}
              placeholder="usuario@ejemplo.com"
              value={value}
            />
          )}
          rules={{
            required: "El correo es requerido",
          }}
        />

        <Controller
          control={form.control}
          disabled={fieldsDisabled}
          name="password"
          render={({ field: { onChange, onBlur, value }, fieldState }) => (
            <Form.Input
              {...inputState}
              autoCapitalize="none"
              // PasswordInput kept the password out of autofill; `secure` alone does not.
              autoComplete="off"
              error={fieldsDisabled ? undefined : fieldState.error?.message}
              importantForAutofill="no"
              label="Contraseña"
              look="outline"
              onBlur={onBlur}
              onChangeText={onChange}
              placeholder="***********"
              secure
              value={value}
            />
          )}
          rules={{ required: "La contraseña es requerida" }}
        />
      </View>

      {renderError()}

      {!fieldsDisabled && (
        <>
          {onResetAccount && (
            <View className="mb-4 justify-end items-end">
              <TouchableOpacity
                accessibilityRole="button"
                disabled={isLoading}
                onPress={onResetAccount}
              >
                <Typography.Text underline variant="bodySmall">
                  {"¿Olvidaste tu contraseña?"}
                </Typography.Text>
              </TouchableOpacity>
            </View>
          )}
          <View className="mb-4 justify-end items-end">
            <TouchableOpacity
              accessibilityRole="button"
              disabled={isLoading}
              onPress={configureServer}
            >
              <Typography.Text
                className="text-text-secondary"
                underline
                variant="bodySmall"
              >
                {"Cambiar servidor"}
              </Typography.Text>
            </TouchableOpacity>
          </View>
        </>
      )}
      <Actions.Button
        disabled={!fieldsDisabled && isLoading}
        loading={!fieldsDisabled && isLoading}
        onPress={fieldsDisabled ? configureServer : form.handleSubmit(onLogin)}
        title={fieldsDisabled ? "Configurar servidor" : "Ingresar"}
        variant="cta"
      />
    </View>
  );
}

export default LoginForm;
