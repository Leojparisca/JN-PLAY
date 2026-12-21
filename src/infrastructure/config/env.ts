export interface RemoteBackendEnvConfig {
  configured: boolean;
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
  configurationError?: string;
}

export function readVapidPublicKey(): string | null {
  return import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim() || null;
}

/**
 * Lee únicamente variables públicas VITE_* permitidas en el navegador.
 * Rechaza cualquier indicio de clave de servicio/administrativa expuesta en cliente.
 */
export function readRemoteBackendEnv(
  envSource: Record<string, string | boolean | undefined> = import.meta.env,
): RemoteBackendEnvConfig {
  const rawUrl = typeof envSource.VITE_SUPABASE_URL === 'string'
    ? envSource.VITE_SUPABASE_URL.trim()
    : '';
  const rawKey = typeof envSource.VITE_SUPABASE_PUBLISHABLE_KEY === 'string'
    ? envSource.VITE_SUPABASE_PUBLISHABLE_KEY.trim()
    : '';

  if ('VITE_SUPABASE_SERVICE_ROLE_KEY' in envSource && envSource.VITE_SUPABASE_SERVICE_ROLE_KEY) {
    return {
      configured: false,
      supabaseUrl: null,
      supabasePublishableKey: null,
      configurationError:
        'Error de seguridad: se detectó VITE_SUPABASE_SERVICE_ROLE_KEY en el cliente. Usa únicamente una clave publicable.',
    };
  }

  if (!rawUrl || !rawKey) {
    return {
      configured: false,
      supabaseUrl: null,
      supabasePublishableKey: null,
    };
  }

  if (rawKey.includes('service_role')) {
    return {
      configured: false,
      supabaseUrl: null,
      supabasePublishableKey: null,
      configurationError:
        'Error de seguridad: la clave configurada parece ser de servicio y no debe usarse en el navegador.',
    };
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Protocolo inválido');
    }
  } catch {
    return {
      configured: false,
      supabaseUrl: null,
      supabasePublishableKey: null,
      configurationError: 'VITE_SUPABASE_URL no es una URL HTTP/HTTPS válida.',
    };
  }

  return {
    configured: true,
    supabaseUrl: rawUrl,
    supabasePublishableKey: rawKey,
  };
}
