import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RegisterPage from './RegisterPage';

const mockRegister = vi.fn();

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    register: mockRegister,
    user: null,
    loading: false,
  }),
}));

function renderRegisterPage() {
  return render(
    <MemoryRouter>
      <RegisterPage />
    </MemoryRouter>
  );
}

function fillAndSubmit(email: string) {
  const emailInput = screen.getByLabelText(/email/i);
  const passwordInput = screen.getByLabelText(/password/i);
  const confirmInput = screen.getByLabelText(/confirm/i);

  fireEvent.change(emailInput, { target: { value: email } });
  fireEvent.change(passwordInput, { target: { value: 'Password123!' } });
  fireEvent.change(confirmInput, { target: { value: 'Password123!' } });

  const submitButton = screen.getByRole('button', { name: /register|sign up|create/i });
  fireEvent.click(submitButton);
}

describe('RegisterPage email validation', () => {
  beforeEach(() => {
    mockRegister.mockReset();
  });

  it('accepts a valid email address', async () => {
    renderRegisterPage();
    fillAndSubmit('user@example.com');

    await waitFor(() => {
      expect(screen.queryByText(/enter a valid email address/i)).not.toBeInTheDocument();
    });
  });

  it('rejects an email with no domain', async () => {
    renderRegisterPage();
    fillAndSubmit('user@');

    await waitFor(() => {
      expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    });
  });

  it('rejects an email with a missing TLD', async () => {
    renderRegisterPage();
    fillAndSubmit('user@example');

    await waitFor(() => {
      expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    });
  });

  it('rejects an email containing whitespace', async () => {
    renderRegisterPage();
    fillAndSubmit('user name@example.com');

    await waitFor(() => {
      expect(screen.getByText(/enter a valid email address/i)).toBeInTheDocument();
    });
  });
});