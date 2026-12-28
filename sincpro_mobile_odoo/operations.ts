import type {
  ChangeFeed,
  Operation,
  OperationOptions,
} from "@sincpro/client-framework";
import {
  localOperation,
  localOperations,
  type OperationProvider,
  withResponseDecoder,
} from "@sincpro/mobile/operations";

export interface OdooModelClient {
  callModel(
    model: string,
    method: string,
    args: unknown[],
    kwargs: object,
    context: object,
    signal?: AbortSignal,
  ): Promise<unknown>;
}

export interface OdooMethod<Input, Output> {
  readonly model: string;
  readonly method: string;
  request(
    input: Input,
    options: OperationOptions,
  ): {
    args?: unknown[];
    kwargs?: Record<string, unknown>;
    context?: Record<string, unknown>;
  };
  decode(response: unknown): Output;
}

/** Bind one explicit method. The host maps idempotency and context only where supported. */
export function odooOperation<Input, Output>(
  client: OdooModelClient,
  operation: Operation<Input, Output>,
  binding: OdooMethod<NoInfer<Input>, NoInfer<Output>>,
  changes?: ChangeFeed,
): OperationProvider {
  if (!binding.model.trim() || !binding.method.trim())
    throw new TypeError("Missing Odoo model or method");
  const mapped = localOperation<Input, unknown>(operation, (input, options) => {
    const {
      args = [],
      kwargs = {},
      context = {},
    } = binding.request(input, options);
    options.signal?.throwIfAborted();
    return client.callModel(
      binding.model,
      binding.method,
      args,
      kwargs,
      context,
      options.signal,
    );
  });
  return {
    operations: [
      withResponseDecoder(operation, (response) => binding.decode(response)),
    ],
    transport: localOperations([mapped], changes),
  };
}
