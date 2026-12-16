import 'fake-indexeddb/auto';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { closeAllDbConnections } from '../src/infrastructure/idb/db';

afterEach(async () => {
  cleanup();
  window.location.hash = '';
  await closeAllDbConnections();
});
