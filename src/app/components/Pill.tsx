import { Text, TouchableOpacity } from 'react-native';
import { type IconName, COLORS } from '../theme';
import { styles } from '../styles';
import { AppIcon } from './AppIcon';

export function Pill({
  label,
  active = false,
  disabled = false,
  onPress,
  icon,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  icon?: IconName;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      activeOpacity={0.75}
      disabled={disabled}
      onPress={onPress}
      style={[styles.pill, active && styles.pillActive, disabled && { opacity: 0.5 }]}
    >
      {icon ? <AppIcon name={icon} size={14} color={active ? COLORS.white : COLORS.inkSoft} /> : null}
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}
