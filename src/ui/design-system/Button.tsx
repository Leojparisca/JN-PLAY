import { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
}

export const Button = ({
  variant = 'secondary',
  size = 'md',
  loading = false,
  fullWidth = false,
  className = '',
  disabled,
  type = 'button',
  children,
  ...rest
}: ButtonProps) => {
  const classes = [
    'mmw-btn',
    `mmw-btn--${variant}`,
    `mmw-btn--${size}`,
    fullWidth ? 'mmw-btn--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {children}
    </button>
  );
};

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  label: string;
  children: ReactNode;
}

export const IconButton = ({
  variant = 'ghost',
  label,
  className = '',
  type = 'button',
  children,
  ...rest
}: IconButtonProps) => (
  <button
    type={type}
    className={`mmw-icon-btn mmw-btn--${variant} ${className}`.trim()}
    aria-label={label}
    title={label}
    {...rest}
  >
    {children}
  </button>
);
