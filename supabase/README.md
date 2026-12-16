# Configuración Remota y Local de Supabase para JN PLAY (Fase 4)

Estas migraciones están listas para ejecutarse en PostgreSQL / Supabase, pero **no** se han conectado ni aplicado a ningún proyecto externo todavía.

## Requisitos previos del propietario

1. **Entorno local (opcional, con Docker Desktop en ejecución):**
   - Inicia Docker Desktop.
   - Ejecuta `npx supabase start` dentro de `C:\Users\LP\.jnmusica\JN-PLAY`.
   - Ejecuta `npx supabase db reset` para aplicar en orden:
      1. `supabase/migrations/20261216000100_initial_schema.sql`
      2. `supabase/migrations/20261216000200_rls_and_security.sql`
      3. `supabase/migrations/20261216000300_rpc_workflows.sql`
      4. `supabase/migrations/20261216000400_sync_push_and_linking.sql`
2. **Proyecto Supabase remoto:**
   - Crea un proyecto en Supabase Dashboard (sin compartir credenciales en repositorios ni chats).
   - Aplica las migraciones en orden desde el SQL Editor o mediante `supabase link` + `supabase db push`.
   - En `Authentication > URL Configuration`, configura la URL del sitio y redirecciones permitidas.
   - En `Authentication > SMTP`, configura un proveedor SMTP propio antes de producción (el SMTP integrado en plan gratuito limita a 2 correos/hora).
3. **Variables locales de frontend:**
   - Copia `.env.example` a `.env.local` (ignorado en `.gitignore`).
   - Completa únicamente `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (`anon` / publishable key).
   - **Nunca** coloques la clave `service_role` en `.env*` del frontend.