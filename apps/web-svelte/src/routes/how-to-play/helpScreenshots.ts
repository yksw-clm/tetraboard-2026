import home from "#lib/assets/help/home-mobile.webp";
import cpu from "#lib/assets/help/cpu-settings-mobile.webp";
import invite from "#lib/assets/help/invite-mobile.webp";
import ready from "#lib/assets/help/room-ready-mobile.webp";
import publicRooms from "#lib/assets/help/public-rooms-mobile.webp";
import roomTabs from "#lib/assets/help/room-tabs-mobile.webp";
import records from "#lib/assets/help/account-records-mobile.webp";
import tournament from "#lib/assets/help/tournament-mobile.webp";
import settings from "#lib/assets/help/browser-settings-mobile.webp";
import desktopNavigation from "#lib/assets/help/navigation-desktop.webp";
import desktopRoom from "#lib/assets/help/room-desktop.webp";

export const helpScreenshots = {
  home: { src: home, width: 780, height: 1688 },
  cpu: { src: cpu, width: 390, height: 844 },
  invite: { src: invite, width: 716, height: 712 },
  ready: { src: ready, width: 780, height: 1688 },
  publicRooms: { src: publicRooms, width: 700, height: 712 },
  roomTabs: { src: roomTabs, width: 780, height: 1688 },
  records: { src: records, width: 668, height: 522 },
  tournament: { src: tournament, width: 716, height: 1196 },
  settings: { src: settings, width: 716, height: 576 },
  desktopNavigation: { src: desktopNavigation, width: 1280, height: 69 },
  desktopRoom: { src: desktopRoom, width: 1280, height: 900 },
};

type Screenshot = (typeof helpScreenshots)[keyof typeof helpScreenshots];
export type Figure = { image: Screenshot; alt: string; caption: string };
