// Returning customers see the app immediately while the session is verified in the background.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

const { mockAuthService } = vi.hoisted(() => ({
  mockAuthService: { getMe: vi.fn(), refreshSession: vi.fn(), logout: vi.fn() },
}));
vi.mock('../services/api/authService', () => ({ authService: mockAuthService, default: mockAuthService }));

import { AuthProvider, useAuth } from '../context/AuthContext';
import { readSessionHint, saveSessionHint } from '../lib/sessionHint';

const KEY = 'wynkie_session_hint';
const user = { id: 'u1', displayName: 'Asha', email: 'asha@example.com', phoneNumber: '99', permissions: ['x'], token: 't' };

function Probe() {
  const { user: current, isLoading } = useAuth();
  return <p>{isLoading ? 'loading' : current ? `hi ${current.displayName}` : 'guest'}</p>;
}
const mount = () => render(<AuthProvider><Probe /></AuthProvider>);

describe('session hint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('stores display fields only', () => {
    saveSessionHint(user);
    const raw = localStorage.getItem(KEY);
    expect(raw).toContain('Asha');
    expect(raw).not.toMatch(/asha@example|phoneNumber|permissions|token/);
  });

  it('ignores hints older than the session lifetime and corrupt data', () => {
    localStorage.setItem(KEY, JSON.stringify({ user: { id: 'u1' }, savedAt: Date.now() - 31 * 864e5 }));
    expect(readSessionHint()).toBeNull();
    localStorage.setItem(KEY, '{bad');
    expect(readSessionHint()).toBeNull();
  });

  it('renders the remembered user before the server answers', async () => {
    saveSessionHint(user);
    let answer;
    mockAuthService.refreshSession.mockReturnValue(new Promise((r) => { answer = r; }));
    mount();
    expect(screen.getByText('hi Asha')).toBeInTheDocument();
    await act(async () => { answer({ token: 'jwt', user: { ...user, displayName: 'Asha K' } }); });
    await waitFor(() => expect(screen.getByText('hi Asha K')).toBeInTheDocument());
  });

  it('signs out and forgets the user when the server rejects the session', async () => {
    saveSessionHint(user);
    mockAuthService.refreshSession.mockRejectedValue(Object.assign(new Error('expired'), { statusCode: 401, status: 401 }));
    mount();
    await waitFor(() => expect(screen.getByText('guest')).toBeInTheDocument());
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
