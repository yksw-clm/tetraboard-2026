import { useContext, useState, type ReactNode } from "react";
import { AccountContext } from "../account/useAccount";
import { ShogiAppearanceProvider } from "@tetraboard/shogi-ui/board";
import {
  ShogiAppearanceSettingsContext,
  useShogiAppearanceSettings,
} from "../../shared/useShogiAppearanceSettings";

type Props = {
  page: string;
  standard?: boolean;
  children: ReactNode;
};

export function ShogiRoomAppearance(props: Props) {
  const account = useContext(AccountContext);
  return account ? <AccountShogiRoomAppearance {...props} /> : props.children;
}

function AccountShogiRoomAppearance({ page, standard, children }: Props) {
  const [boardVisible, setBoardVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const settings = useShogiAppearanceSettings({
    page,
    recheckWhileVisible: boardVisible || settingsVisible,
  });
  return (
    <ShogiAppearanceSettingsContext.Provider
      value={{ ...settings, setBoardVisible, setSettingsVisible }}
    >
      <ShogiAppearanceProvider selected={settings.selected} standard={standard}>
        {children}
      </ShogiAppearanceProvider>
    </ShogiAppearanceSettingsContext.Provider>
  );
}
