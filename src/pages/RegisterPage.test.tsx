import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RegisterPage, {
  PASSWORD_REQUIREMENTS,
  getPasswordStrengthLabel,
  friendlyError,
} from './RegisterPage';
import { renderWithProviders } from '../test/utils';
import { ApiError } from '../utils/AppError';

const registerMock = vi.fn();

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    register: registerMock,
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

describe('PASSWORD_REQUIREMENTS', () => {
  const requirementById = (id: string) => {
    const requirement = PASSWORD_REQUIREMENTS.find((r) => r.id === id);
    if (!requirement) {
      throw new Error(`Missing password requirement: ${id}`);
    }
    return requirement;
  };

  it('has five requirements', () => {
    expect(PASSWORD_REQUIREMENTS).toHaveLength(5);
  });

  it('checks minimum length', () => {
    const requirement = requirementById('length');
    expect(requirement.test('short')).toBe(false);
    expect(requirement.test('longenough')).toBe(true);
  });

  it('checks uppercase letter', () => {
    const requirement = requirementById('uppercase');
    expect(requirement.test('lowercase')).toBe(false);
    expect(requirement.test('Uppercase')).toBe(true);
  });

  it('checks lowercase letter', () => {
    const requirement = requirementById('lowercase');
    expect(requirement.test('UPPERCASE')).toBe(false);
    expect(requirement.test('Lowercase')).toBe(true);
  });

  it('checks number', () => {
    const requirement = requirementById('number');
    expect(requirement.test('NoNumbers')).toBe(false);
    expect(requirement.test('Number1')).toBe(true);
  });

  it('checks special character', () => {
    const requirement = requirementById('special');
    expect(requirement.test('NoSpecial1')).toBe(false);
    expect(requirement.test('Special!1')).toBe(true);
  });
});

describe('getPasswordStrengthLabel', () => {
  it('returns an empty label for an empty password', () => {
    expect(getPasswordStrengthLabel('')).toBe('');
  });

  it('returns Strong at full match', () => {
    expect(getPasswordStrengthLabel('Password1!')).toBe('Strong');
  });

  it('returns Fair at 0.6 or above', () => {
    expect(getPasswordStrengthLabel('Password1')).toBe('Fair');
    expect(getPasswordStrengthLabel('password1!')).toBe('Fair');
  });

  it('returns Weak below 0.6', () => {
    expect(getPasswordStrengthLabel('password')).toBe('Weak');
    expect(getPasswordStrengthLabel('Password')).toBe('Weak');
  });
});

describe('friendlyError', () => {
  const CHECK_DETAILS_MESSAGE = 'Please check your details and try again.';
  const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

  it('returns the check-your-details message for validation status', () => {
    const error = new ApiError('Validation failed', 400, 'VALIDATION_ERROR');
    expect(friendlyError(error)).toBe(CHECK_DETAILS_MESSAGE);
  });

  it('returns the check-your-details message for bad-request status', () => {
    const error = new ApiError('Bad request', 400, 'BAD_REQUEST');
    expect(friendlyError(error)).toBe(CHECK_DETAILS_MESSAGE);
  });

  it('returns the generic message for other ApiError statuses', () => {
    const error = new ApiError('Server error', 500, 'INTERNAL_ERROR');
    expect(friendlyError(error)).toBe(GENERIC_MESSAGE);
  });

  it('returns the generic message for non-ApiError values', () => {
    expect(friendlyError(new Error('boom'))).toBe(GENERIC_MESSAGE);
    expect(friendlyError('boom')).toBe(GENERIC_MESSAGE);
    expect(friendlyError(null)).toBe(GENERIC_MESSAGE);
  });
});