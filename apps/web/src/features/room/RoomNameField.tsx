import { AppTextField } from "../../shared/ui/AppTextField";

export function RoomNameField({
  value,
  onChange,
  disabled,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  error?: string;
}) {
  return (
    <AppTextField
      value={value}
      onChange={onChange}
      isDisabled={disabled}
      isInvalid={Boolean(error)}
    >
      <AppTextField.Label>ルーム名</AppTextField.Label>
      <AppTextField.Input autoComplete="off" />
      <AppTextField.Description>1〜20文字（URLは使えません）</AppTextField.Description>
      {error && <AppTextField.Error>{error}</AppTextField.Error>}
    </AppTextField>
  );
}
