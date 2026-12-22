import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppShell } from '../src/ui/components/AppShell';
import { openAgendaMonth } from '../src/ui/navigation';
import { InMemoryRemoteProtocolServer } from './helpers/remoteProtocolHarness';

it('abre Mes aunque Agenda estuviera en Semana y desplaza al inicio', async () => {
  const server = new InMemoryRemoteProtocolServer();
  server.registerVerifiedAccount('Admin', 'month@team.test', 'password123');
  const gateway = server.createDeviceGateway('month@team.test');
  await gateway.createRemoteTeamWithAdmin({ id: crypto.randomUUID(), nombre: 'Equipo Mes' });
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  render(<AppShell dbName={'month-' + crypto.randomUUID()} remoteGateway={gateway} />);
  await screen.findAllByText('Equipo Mes');
  fireEvent.click(screen.getAllByRole('button', { name: 'Agenda' })[0]);
  fireEvent.click(await screen.findByRole('tab', { name: 'Semana' }));
  act(() => openAgendaMonth());
  expect(screen.getByRole('tab', { name: 'Mes' }).getAttribute('aria-selected')).toBe('true');
  expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  scroll.mockRestore();
});
