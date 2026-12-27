/** Discord lists shared by the dashboard pickers (see Select.tsx for the picker itself). */
export type Resources = { channels: { id: string; name: string; type: number }[]; roles: { id: string; name: string }[]; emojis?: Emoji[] };
export type Emoji = { id: string; name: string; animated: boolean };
