import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomePage } from '../src/ui/pages/HomePage';
import { NotificationPage } from '../src/ui/pages/NotificationPage';
import { ServiceForm } from '../src/ui/components/ServiceForm';
import { getMusicalFunctionIcon } from '../src/domain/musicalFunctions';
import { Membership } from '../src/domain/models';

const member: Membership = { id: 'm', team_id: 't', user_id: 'u', rol: 'musico', estado: 'activa',
  origen: 'invitacion', revision: 1, created_at: '', updated_at: '' };

describe('Experiencia móvil', () => {
  it('prioriza el saludo y ofrece un paso útil en un mes vacío', async () => {
    render(<HomePage dbName={'home-' + crypto.randomUUID()} workspace={{ activeTeam: { id: 't', nombre: 'Coro' } } as never}
      activeRemoteMembership={member} profileDisplayName="Ana" isOnline onNavigateToSongs={vi.fn()} />);
    const greeting = screen.getByRole('heading', { name: /Hola Ana/i });
    const progress = await screen.findByText('Tu progreso este mes');
    expect(greeting.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await screen.findByText('Tu mes apenas comienza.')).toBeDefined();
    expect(screen.getByText('Servicios confirmados')).toBeDefined();
    expect(screen.getByText('Ensayos asistidos')).toBeDefined();
    expect(screen.getByRole('button', { name: /Agenda/i })).toBeDefined();
  });
  it('separa acciones y recientes en la bandeja', async () => {
    render(<NotificationPage dbName={'inbox-' + crypto.randomUUID()} membership={member}
      items={[]} reads={[]} onRead={async () => {}} onOpen={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Recientes' })).toBeDefined();
    expect(screen.getByText('Estás al día')).toBeDefined();
    expect(screen.queryByText('Requiere tu acción')).toBeNull();
  });
  it('conserva la fecha elegida al abrir el formulario', async () => {
    render(<ServiceForm teamId="t" initialDate="2026-12-25" members={[]} setlists={[]}
      setlistService={{} as never} onSubmit={async () => {}} onCancel={vi.fn()} />);
    expect((screen.getByLabelText(/Fecha/) as HTMLInputElement).value).toBe('2026-12-25');
    fireEvent.click(screen.getByRole('button', { name: /Siguiente/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Guardar servicio/ })).toBeDefined());
  });
  it.each([['Piano','piano'],['Teclado','piano'],['Voz','mic'],['Coro','mic'],['Bajo','guitar'],
    ['Guitarra','guitar'],['Director de Talkback','headphones'],['Dirección','flame'],['Percusión','drum']])(
    'asocia %s con su icono', (name, icon) => expect(getMusicalFunctionIcon(name)).toBe(icon));
});
