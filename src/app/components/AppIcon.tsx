import { Ionicons } from '@expo/vector-icons';
import { COLORS, type IconName } from '../theme';

export function AppIcon({ name, size = 20, color = COLORS.ink }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}
