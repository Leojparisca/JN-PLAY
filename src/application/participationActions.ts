import type { createAgendaService } from './agendaService';
import { guardParticipation } from '../domain/rateLimit';

type Agenda = ReturnType<typeof createAgendaService>;
export function registerParticipationFromUI(agenda: Agenda, input: Parameters<Agenda['registerParticipation']>[0]) {
  return guardParticipation(input, () => agenda.registerParticipation(input));
}
