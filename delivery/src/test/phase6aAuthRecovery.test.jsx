import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DeliveryAuthPanel } from '../components/DeliveryAuthPanel';
import { deliveryApi } from '../services/api/deliveryApi';

describe('Delivery Portal Phase 6A — Login, Forgot Password & Reset Flow', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows Forgot Password? link on Delivery login and handles recovery submission', async () => {
    const spy = vi.spyOn(deliveryApi, 'requestPasswordReset').mockResolvedValue({
      message: 'If an account exists with this email, a verification code and recovery link have been sent.',
    });

    render(<DeliveryAuthPanel onAuthenticated={vi.fn()} onRetryBootstrap={vi.fn()} />);

    const forgotBtn = screen.getByRole('button', { name: /Forgot Password\?/i });
    expect(forgotBtn).toBeTruthy();

    fireEvent.click(forgotBtn);
    fireEvent.change(screen.getByLabelText(/Registered Email/i), { target: { value: 'rider@wynkie.in' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Recovery Link & Code/i }));

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ email: 'rider@wynkie.in' });
      expect(screen.getByRole('status')).toBeTruthy();
    });
  });
});
