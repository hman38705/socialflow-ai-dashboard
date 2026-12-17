import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import RegisterPage from './RegisterPage';
import { useAuth } from '../contexts/AuthContext';

vi.mock('../contexts/AuthContext', () => ({
  useAuth: vi.fn(),
}));

const mockedUseAuth = vi.mocked(useAuth);

describe('RegisterPage', () => {
  const register = vi.fn();

  beforeEach(() => {
    register.mockReset();
    register.mockResolvedValue(undefined);
    mockedUseAuth.mockReturnValue({
      register,
    } as unknown as ReturnType<typeof useAuth>);
  });

  const renderRegisterPage = () =>
    render(
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>
    );

  const fillValidFields = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(screen.getByLabelText(/email/i), 'user@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'Password123!');
    await user.type(
      screen.getByLabelText(/confirm password/i),
      'Password123!'
    );
  };

  it('shows a terms error and does not call register when terms are not accepted', async () => {
    const user = userEvent.setup();
    renderRegisterPage();

    await fillValidFields(user);

    const termsCheckbox = screen.getByLabelText(
      'I agree to the Terms of Service and Privacy Policy.'
    );
    expect(termsCheckbox).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: /register|sign up/i }));

    expect(
      await screen.findByText('You must accept the terms to continue.')
    ).toBeInTheDocument();
    expect(register).not.toHaveBeenCalled();
  });

  it('does not show a terms error and calls register when terms are accepted', async () => {
    const user = userEvent.setup();
    renderRegisterPage();

    await fillValidFields(user);

    const termsCheckbox = screen.getByLabelText(
      'I agree to the Terms of Service and Privacy Policy.'
    );
    await user.click(termsCheckbox);
    expect(termsCheckbox).toBeChecked();

    await user.click(screen.getByRole('button', { name: /register|sign up/i }));

    await waitFor(() => {
      expect(register).toHaveBeenCalled();
    });
    expect(
      screen.queryByText('You must accept the terms to continue.')
    ).not.toBeInTheDocument();
  });
});