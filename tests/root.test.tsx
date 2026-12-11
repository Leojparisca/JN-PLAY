import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { Root } from '../src/components/Root';

beforeEach(() => {
  cleanup();
});

describe('JN PLAY - Root component', () => {
  it('renders the application title', () => {
    const { getByText } = render(<Root />);
    expect(getByText('JN PLAY')).toBeDefined();
  });

  it('renders the subtitle', () => {
    const { getByText } = render(<Root />);
    expect(getByText('Gestión de equipos de alabanza')).toBeDefined();
  });

  it('renders the features', () => {
    const { getAllByText } = render(<Root />);
    const features = getAllByText(/^(Organización|Acceso móvil|Identidad visual)$/);
    expect(features).toHaveLength(3);
  });
});