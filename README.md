# @sincpro/mobile-odoo

Integración opcional para [Mobile 4](https://github.com/Sincpro-SRL/sincpro_mobile).
El módulo registra los repositorios, las migraciones y el contexto de Odoo. La app
elige las pantallas, las rutas, la política de sincronización y los demás backends.

## Migrar desde 2.x

Esta línea requiere un **major**. Actualizá el host cuando el nuevo paquete esté
publicado en npm. Verificá primero las versiones publicadas y las dependencias de
Mobile y Mobile UI.

```sh
npm view @sincpro/mobile-odoo version peerDependencies
npx expo install @sincpro/mobile@^4 @sincpro/mobile-ui@^3.6 @sincpro/client-framework@^3.12.1
npx expo install @sincpro/mobile-odoo expo-secure-store react-native-webview react-native-svg
npx expo install --check
```

- La base probada es Expo SDK 58, React 19.3, React Native 0.88.2 y NativeWind 4.2.7.
  Conservá `keep_classnames: true` en Metro para los servicios y agregá
  `./node_modules/@sincpro/mobile-odoo/dist/**/*.js` a `content` de Tailwind.
- Reconstruí el binario si no incluye SecureStore. La migración retira las contraseñas
  del perfil SQLite y conserva el servidor, el perfil y el trabajo pendiente.
  **Pedí un nuevo inicio de sesión con la misma cuenta al actualizar**. Las filas
  antiguas carecen de un origen verificado y no se copian al almacén seguro.
- Eliminá referencias a `OdooScreen`, navegadores y contextos de login antiguos.
  Importá las pantallas por nombre. Las rutas pertenecen al host.
- Retirá `session.password`. Usá `getOdooClient()` para operaciones autenticadas.
  Importá eventos desde `@sincpro/mobile-odoo/domain/events`.
- Los repositorios del módulo gestionan un único perfil y un único servidor.
  Usá los comandos públicos para operar sobre ellos.

## Arranque y navegación

Prepará el shell una sola vez fuera de React. El layout raíz renderiza
`<AppShell shell={shell}><RootStack /></AppShell>`. Mobile inicializa la base
antes de montar los proveedores. En el host con Expo Router, el stack permanece
montado durante la restauración.

```tsx
import { defineAppShell } from "@sincpro/mobile";
import { odooModule, OdooProvider, useOdoo } from "@sincpro/mobile-odoo";
import { Stack } from "expo-router";

export const shell = defineAppShell({
  domains: [odooModule],
  providers: [OdooProvider],
});

export function RootStack() {
  const { restoration, session } = useOdoo();
  const ready = restoration === "ready";
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!ready}>
        <Stack.Screen name="startup" />
      </Stack.Protected>
      <Stack.Protected guard={ready && !session}>
        <Stack.Screen name="login" />
        <Stack.Screen name="server" />
      </Stack.Protected>
      <Stack.Protected guard={ready && !!session}>
        <Stack.Screen name="profile" />
        <Stack.Screen name="settings" />
      </Stack.Protected>
    </Stack>
  );
}
```

Los nombres del ejemplo corresponden a archivos del host. En `startup` mostrá
actividad durante `restoring`. En `failed`, mostrá `authError` y un botón que llame a
`retryRestore()`. Una restauración local puede completarse sin red. Usá
`authIsLoading` para ingreso y salida, y `serverIsLoading` para cambios de servidor.
Los botones duplicados no inician una segunda transición.

```tsx
import { LoginScreen, ServerScreen } from "@sincpro/mobile-odoo";
import { router } from "expo-router";

export function LoginRoute() {
  return <LoginScreen onConfigureServer={() => router.push("/server")} />;
}

export function ServerRoute() {
  return <ServerScreen onBack={() => router.back()} />;
}
```

| Pantalla opcional    | Contrato del host                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| `LoginScreen`        | `onConfigureServer` abre la configuración. El enlace de recuperación aparece al pasar `onResetAccount`. |
| `ServerScreen`       | Tras guardar, recibe la dirección normalizada en `onSaved(server)` o vuelve con `onBack`.               |
| `ResetAccountScreen` | `onRequestReset(email)` ejecuta la recuperación del host. La promesa rechazada permite reintentar.      |
| `ProfileScreen`      | `onSettings`, `onDatabase` y `onBack` son opcionales. La base se ofrece en modo de depuración.          |
| `SettingsScreen`     | `onBack` vuelve al perfil. Activá `showPrinter` solo si la app usa impresora.                           |
| `OdooPortalScreen`   | El host protege la ruta del portal y puede invocar `reloadOdooPortal()`.                                |

Podés usar solo `useOdoo()` y tus propios formularios. `login(user, password)` y
`logout()` resuelven un booleano. Consultá `authError` ante fallos.
`setServerParams({server, database})` y `deleteServerParams()` rechazan si el
perfil local sigue vinculado. Si una dirección antigua es inválida o falta, el
proveedor expone `serverParams: null` y deja reparar la configuración desde el
acceso. Conservá la base de datos y el servidor original cuando el perfil lo
identifica. Un dominio sin esquema usa HTTPS.

**Cerrar sesión conserva las ventas, los cambios sin enviar y el servidor.** Al volver a ingresar, el servidor, la base, el usuario de Odoo y la empresa principal deben coincidir. Una sesión cerrada requiere autenticación incluso si queda una credencial anterior. Usá una instalación separada para otra cuenta. Antes de transferir un dispositivo, conciliá los pendientes, verificá el respaldo y seguí el procedimiento de restablecimiento del host.

Un cierre confirmado deja una marca en el perfil antes de limpiar las credenciales
y detener Mobile. Si se interrumpe, `retryRestore()` completa el cierre pendiente.
La cuenta permanece bloqueada aun si la app se reinicia con la marca guardada.

## Leer localmente y confirmar con Odoo

Registrá el repositorio local y `getOdooClient()` como dependencias del bounded context. Cada Feature usa su dependencia directamente. Al migrar desde 3.x eliminá los imports de `@sincpro/mobile-odoo/operations` y la composición de proveedores. Por ejemplo, el adaptador de entregas puede implementar este método.

```ts
import { getOdooClient, OdooUnconfirmedResponse } from "@sincpro/mobile-odoo";

export async function confirmDelivery(
  id: number,
  requestId: string,
  signal?: AbortSignal,
) {
  const result = await getOdooClient().callModel<unknown>(
    "stock.picking",
    "confirm_from_device",
    [[id]],
    { request_id: requestId },
    {},
    signal,
  );
  if (result !== true) throw new OdooUnconfirmedResponse();
}
```

El ejemplo requiere un método propio en Odoo que reconozca `request_id`. Guardá esa identidad con el envío antes de despacharlo. El cliente comprueba la cancelación hasta el despacho. Si se pierde la respuesta, conciliá con el servidor antes de repetir el envío. Publicá los cambios de la vista al confirmar la escritura local. El [ejemplo probado](tests/OdooClient.test.cjs) ejecuta un Command con el cliente inyectado.

## Integrar servicios propios

Registrá `odooModule` una vez. Sus casos de uso están en `odooBoundedContext`.
Desde un servicio o una prueba podés ejecutar `CommandLogin`, `CommandLogout`,
`CommandRestoreSession`, `CommandSaveServer`, `CommandServerParams` y
`CommandDeleteServer`. Desde React usá las acciones del proveedor para que
se actualice también el estado de la interfaz.

Los eventos `OdooLoggedInEvent` y `OdooLoggedOutEvent` se consumen con
`@miBoundedContext.handler([OdooLoggedInEvent])` o como entrada de una
feature. La cola entrega al menos una vez. El cierre limpia el cliente de inmediato
y su handler puede repetirse sin borrar una sesión posterior.

SecureStore vincula la credencial a servidor, base, usuario e identificador.
Para pruebas o plataformas con otra política de almacenamiento, reemplazá
el puerto antes de crear el shell. En web proporcioná una implementación
apropiada para el host. Evitá persistir claves en texto plano.

```ts
import {
  odooBoundedContext,
  type SessionCredentials,
} from "@sincpro/mobile-odoo";

export function configureCredentials(credentials: SessionCredentials) {
  odooBoundedContext.addDependency("credentials", credentials, {
    replaces: odooBoundedContext.deps.credentials,
  });
}
```

## Verificación

```sh
make format
make verify-format
CI=true make test
make build
```

El build comprueba el código emitido, React Compiler, el
[contrato TypeScript del consumidor](tests/package/consumer.tsx), los exports
de npm y la composición de operaciones. Las pruebas incluyen migración sobre
SQLite, reintentos, cambios de cuenta y resultados tardíos.

Capturas del emulador Android API 36 con Expo Go, AppShell, SQLite y SecureStore.
Las respuestas de Odoo y el envío de recuperación se simularon.

[Acceso](docs/images/login-android.png) · [Servidor con teclado](docs/images/server-android.png) · [Perfil](docs/images/profile-android.png)

En la verificación de SDK 58, NativeWind 4 usa `react-native-css-interop`, que
registra `ImageBackground`. React Native avisa de su deprecación. Yarn también
advierte sobre el campo `engines.pnpm` de `tailwind-variants@3.2.2`. No se
suprimen estos avisos.

## Respuestas inciertas

Después de despachar una escritura, un corte de red, una respuesta sin identificador válido o un cambio de cuenta requieren conciliación. Se conserva el identificador del intento en la aplicación. Verificá el efecto en el servidor antes de volver a enviar. Las llamadas de lectura estándar mantienen su política de reintentos. Los métodos personalizados se tratan como posibles escrituras.

La credencial de dispositivo queda asociada también a la empresa principal. Tras actualizar, una credencial anterior sin empresa exige volver a iniciar sesión. Si el perfil local carece de una empresa válida, recuperá y verificá la titularidad de sus datos antes de habilitar una nueva sesión.
