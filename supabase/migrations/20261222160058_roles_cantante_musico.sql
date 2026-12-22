-- Migración aplicada en Supabase: 20261222160058_roles_cantante_musico
-- Reemplaza el rol 'integrante' por 'cantante' y 'musico' en tablas y RPCs

ALTER TABLE public.memberships DROP CONSTRAINT IF EXISTS memberships_rol_check;
ALTER TABLE public.invitations DROP CONSTRAINT IF EXISTS invitations_rol_sugerido_check;
ALTER TABLE public.join_requests DROP CONSTRAINT IF EXISTS join_requests_rol_asignado_check;

UPDATE public.memberships SET rol = 'musico', revision = revision + 1 WHERE rol = 'integrante';
UPDATE public.invitations SET rol_sugerido = 'musico' WHERE rol_sugerido = 'integrante';
UPDATE public.join_requests SET rol_asignado = 'musico' WHERE rol_asignado = 'integrante';

ALTER TABLE public.memberships
  ADD CONSTRAINT memberships_rol_check
  CHECK (rol IN ('administrador', 'director_musical', 'lider', 'cantante', 'musico'));

ALTER TABLE public.invitations
  ADD CONSTRAINT invitations_rol_sugerido_check
  CHECK (rol_sugerido IN ('administrador', 'director_musical', 'lider', 'cantante', 'musico'));

ALTER TABLE public.join_requests
  ADD CONSTRAINT join_requests_rol_asignado_check
  CHECK (rol_asignado IN ('administrador', 'director_musical', 'lider', 'cantante', 'musico'));
