import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RegisterPage from './RegisterPage';

const registerMock = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    register: registerMock,
    user: null,
    loading: false,
  }),
}));

const renderRegisterPage = () =>
  render(
    <MemoryRouter>
      <RegisterPage />
    </MemoryRouter>
  );

const getPasswordInput = () => {
  const input = document.querySelector('input[type="password"]');
  if (!input) {
    throw new Error('Password input not found');
  }
  return input as HTMLInputElement;
};

const getStrengthBar = () => {
  const label = screen.getByText(/^(Weak|Fair|Strong)$/);
  const bar = label.parentElement?.querySelector('div');
  if (!bar) {
    throw new Error('Strength bar not found');
  }
  return bar;
};

describe('RegisterPage password strength thresholds', () => {
  beforeEach(() => {
    registerMock.mockReset();
  });

  it('shows Weak with bg-trend-down below 0.6 (2 of 5 requirements met)', () => {
    renderRegisterPage();

    // 2 of 5 requirements: length >= 8 and a lowercase letter
    fireEvent.change(getPasswordInput(), { target: { value: 'abcdefgh' } });

    expect(screen.getByText('Weak')).toBeInTheDocument();
    expect(getStrengthBar().className).toContain('bg-trend-down');
  });

  it('shows Fair with bg-primary-blue at or above 0.6 (3 of 5 requirements met)', () => {
    renderRegisterPage();

    // 3 of 5 requirements: length >= 8, lowercase letter, uppercase letter
    fireEvent.change(getPasswordInput(), { target: { value: 'Abcdefgh' } });

    expect(screen.getByText('Fair')).toBeInTheDocument();
    expect(getStrengthBar().className).toContain('bg-primary-blue');
  });

  it('shows Strong with bg-trend-up at 1 (all 5 requirements met)', () => {
    renderRegisterPage();

    // All 5 requirements: length >= 8, lowercase, uppercase, number, special char
    fireEvent.change(getPasswordInput(), { target: { value: 'Abcdef1!' } });

    expect(screen.getByText('Strong')).toBeInTheDocument();
    expect(getStrengthBar().className).toContain('bg-trend-up');
  });
});