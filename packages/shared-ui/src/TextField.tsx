import { useMemo } from 'react';
import { StyleSheet, TextInput, type TextInputProps } from 'react-native';

import { useTheme } from './theme';

export type TextFieldProps = TextInputProps;

/**
 * Themed text field: semantic surface/border/placeholder from tokens.
 * All other props (value, onChangeText, multiline, ...) pass through.
 */
export function TextField({ style, multiline, editable = true, ...rest }: TextFieldProps) {
  const theme = useTheme();
  const styles = useMemo(
    () =>
      StyleSheet.create({
        base: {
          ...theme.typography.body,
          minHeight: theme.control.minTouchTarget,
          borderWidth: 1,
          borderColor: theme.color.border.subtle,
          borderRadius: theme.radius.panel,
          backgroundColor: theme.color.surface.primary,
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
        },
        multiline: {
          minHeight: 72,
          textAlignVertical: 'top',
        },
        disabled: {
          backgroundColor: theme.color.surface.inset,
          color: theme.color.text.tertiary,
        },
      }),
    [theme],
  );

  return (
    <TextInput
      {...rest}
      multiline={multiline}
      editable={editable}
      placeholderTextColor={
        rest.placeholderTextColor ?? theme.color.text.tertiary
      }
      style={[
        styles.base,
        multiline && styles.multiline,
        !editable && styles.disabled,
        style,
      ]}
    />
  );
}
