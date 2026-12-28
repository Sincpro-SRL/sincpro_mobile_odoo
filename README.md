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

**Antes de cerrar sesión, sincronizá los cambios pendientes.** El cierre explícito
reinicia los datos locales de Mobile, incluida la cola, y conserva el servidor.
Si falta la credencial, volvé a ingresar con la misma cuenta. Si necesitás cambiar
de cuenta sin recuperar el acceso, ofrecé un cierre explícito con confirmación
del borrado. Nunca lo ejecutes automáticamente ante un fallo de restauración.

Un cierre confirmado deja una marca en el perfil antes de limpiar las credenciales
y detener Mobile. Si se interrumpe, `retryRestore()` completa el cierre pendiente.
La cuenta permanece bloqueada aun si la app se reinicia con la marca guardada.

## Combinar operaciones locales y Odoo

Una pantalla puede leer desde un repositorio local y enviar una operación a
Odoo mediante la misma API de Mobile. Este ejemplo lee el nombre de un contacto
con `res.partner.read` y valida la respuesta en el límite del adaptador.

```ts
import { apiOf, operation } from "@sincpro/client-framework";
import { composeOperations } from "@sincpro/mobile/operations";
import { getOdooClient, odooOperation } from "@sincpro/mobile-odoo";

const customer = operation<{ id: number }, string>({
  identity: "sales.Customer",
  role: "get",
  query: true,
  entities: ["Customer"],
  targets: {},
});

const remote = odooOperation(getOdooClient(), customer, {
  model: "res.partner",
  method: "read",
  request: ({ id }) => ({ args: [[id]], kwargs: { fields: ["name"] } }),
  decode: (result) => {
    if (!Array.isArray(result) || typeof result[0]?.name !== "string")
      throw new TypeError("Respuesta de contacto inválida");
    return result[0].name;
  },
});

export const api = apiOf({ customer }, composeOperations([remote]));
// Una vez autenticado, await api.customer({ id: 7 }) devuelve un string.
```

Agregá proveedores locales a `composeOperations` para otras operaciones.
Cada operación tiene un dueño. La cola, la sincronización y la resolución de
conflictos pertenecen a la aplicación. El adaptador acepta cualquier cliente
con `callModel` y un cuarto argumento opcional `ChangeFeed`. Una implementación
sin interfaz puede importar `@sincpro/mobile-odoo/operations` directamente.

En escrituras, mapeá `options.idempotencyKey` solo si el método remoto la
reconoce. El cliente comprueba la cancelación antes de despachar la operación,
incluso si la señal llega mientras espera la autenticación o la red. Si inyectás
un cliente propio, verificá el sexto argumento de `callModel` (`signal?: AbortSignal`)
antes del envío. La cancelación posterior al despacho no revierte la operación.
Si la escritura
llegó al servidor y el resultado es inválido, tratá `unknown_outcome` como
un resultado por reconciliar antes de reintentar. Hay un
[ejemplo ejecutable con lectura local y confirmación remota](tests/package/operations.test.mjs).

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
