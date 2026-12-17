import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import RegisterPage from './RegisterPage';
import { renderWithProviders } from '../test/utils';

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    register: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    user: null,
    isAuthenticated: false,
    loading: false,
  }),
}));

describe('RegisterPage confirm password mismatch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderRegisterPage = () =>
    renderWithProviders(<RegisterPage />, { route: '/register' });

  const getPasswordInput = () =>
    screen.getByLabelText(/^password$/i) as HTMLInputElement;

  const getConfirmPasswordInput = () =>
    screen.getByLabelText(/confirm password/i) as HTMLInputElement;

  it('does not show the mismatch error before the confirm field is blurred', () => {
    renderRegisterPage();

    fireEvent.change(getPasswordInput(), {
      target: { value: 'Password123!' },
    });
    fireEvent.change(getConfirmPasswordInput(), {
      target: { value: 'Different123!' },
    });

    expect(screen.queryByText('Passwords do not match.')).not.toBeInTheDocument();
  });

  it('shows the mismatch error after blurring the confirm field with differing values', () => {
    renderRegisterPage();

    fireEvent.change(getPasswordInput(), {
      target: { value: 'Password123!' },
    });
    fireEvent.change(getConfirmPasswordInput(), {
      target: { value: 'Different123!' },
    });
    fireEvent.blur(getConfirmPasswordInput());

    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
  });

  it('clears the mismatch error when the confirm value matches the password', () => {
    renderRegisterPage();

    fireEvent.change(getPasswordInput(), {
      target: { value: 'Password123!' },
    });
    fireEvent.change(getConfirmPasswordInput(), {
      target: { value: 'Different123!' },
    });
    fireEvent.blur(getConfirmPasswordInput());

    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();

    fireEvent.change(getConfirmPasswordInput(), {
      target: { value: 'Password123!' },
    });

    expect(screen.queryByText('Passwords do not match.')).not.toBeInTheDocument();
  });
});