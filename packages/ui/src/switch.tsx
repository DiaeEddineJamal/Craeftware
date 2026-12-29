/* A switch: beUI's (role="switch", reduced motion), named by a visible label or aria-label. */
import { Switch as BeSwitch } from '@craeftware/ui/motion/switch';

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  label,
  className,
  ...aria
}: {
  checked: boolean;
  onCheckedChange(v: boolean): void;
  disabled?: boolean;
  /** Visible text beside the switch, also its name. */
  label?: string;
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <BeSwitch
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      label={label}
      ariaLabel={aria['aria-label']}
      className={className}
    />
  );
}
