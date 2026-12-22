import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  getDefaultShowChordsForRole,
  getHumanRoleLabel,
  isLeadershipRole,
  normalizeTeamRole,
} from '../src/domain/labels';
import { ArrangementWithStructure } from '../src/domain/models';
import { ChordTextView } from '../src/ui/components/ChordTextView';

const sampleArrangement: ArrangementWithStructure = {
  id: 'arr-1',
  team_id: 'team-1',
  song_id: 'song-1',
  nombre_arreglo: 'Original',
  tonalidad_base_raiz: 'G',
  tonalidad_base_modo: 'mayor',
  preferencia_alteraciones: 'auto',
  es_predeterminado: true,
  estado_editorial: 'publicado',
  revision: 1,
  created_at: '2026-12-22T00:00:00Z',
  updated_at: '2026-12-22T00:00:00Z',
  secciones: [
    {
      id: 'sec-1',
      team_id: 'team-1',
      arrangement_id: 'arr-1',
      orden: 1,
      tipo_seccion: 'coro',
      etiqueta_seccion: 'Coro',
      revision: 1,
      created_at: '2026-12-22T00:00:00Z',
      updated_at: '2026-12-22T00:00:00Z',
      lineas: [
        {
          id: 'line-1',
          team_id: 'team-1',
          song_section_id: 'sec-1',
          orden: 1,
          tipo_linea: 'letra_con_acordes',
          texto_letra: 'Grande es tu fidelidad',
          revision: 1,
          created_at: '2026-12-22T00:00:00Z',
          updated_at: '2026-12-22T00:00:00Z',
          acordes: [
            {
              id: 'ch-1',
              team_id: 'team-1',
              section_line_id: 'line-1',
              orden_en_linea: 1,
              posicion_caracter: 0,
              nota_raiz: 'G',
              cualidad: '',
              tensiones: '',
              revision: 1,
              created_at: '2026-12-22T00:00:00Z',
              updated_at: '2026-12-22T00:00:00Z',
            },
          ],
        },
      ],
    },
  ],
};

describe('Roles Cantante y Músico + vista predeterminada Letra/Acordes', () => {
  it('abre Letra por defecto para cantante y Acordes para musico y liderazgo', () => {
    expect(getDefaultShowChordsForRole('cantante')).toBe(false);
    expect(getDefaultShowChordsForRole('musico')).toBe(true);
    expect(getDefaultShowChordsForRole('director_musical')).toBe(true);
    expect(getDefaultShowChordsForRole('lider')).toBe(true);
    expect(getDefaultShowChordsForRole('administrador')).toBe(true);
    expect(getDefaultShowChordsForRole(null)).toBe(true);
  });

  it('normaliza el rol legado integrante a musico y distingue liderazgo', () => {
    expect(normalizeTeamRole('integrante')).toBe('musico');
    expect(getHumanRoleLabel('cantante')).toBe('Cantante');
    expect(getHumanRoleLabel('musico')).toBe('Músico');
    expect(isLeadershipRole('administrador')).toBe(true);
    expect(isLeadershipRole('director_musical')).toBe(true);
    expect(isLeadershipRole('lider')).toBe(true);
    expect(isLeadershipRole('cantante')).toBe(false);
    expect(isLeadershipRole('musico')).toBe(false);
  });

  it('oculta acordes y controles de transposición cuando showChords es false (modo Letra)', () => {
    const { rerender } = render(
      <ChordTextView arrangement={sampleArrangement} showChords={false} />,
    );
    expect(screen.getByText(/Grande/)).toBeTruthy();
    expect(screen.queryByLabelText('Semitonos')).toBeNull();
    expect(screen.queryByLabelText('Acordes')).toBeNull();

    rerender(<ChordTextView arrangement={sampleArrangement} showChords={true} />);
    expect(screen.getByLabelText('Semitonos')).toBeTruthy();
    expect(screen.getByLabelText('Acordes')).toBeTruthy();
  });
});
