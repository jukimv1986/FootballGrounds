// Loads every match add-on in ./addons (each registers itself, see matchaddonregistry.ts).
import.meta.glob('./addons/*.ts', { eager: true });

export { CreateMatchAddons, ForEachAddon } from './matchaddonregistry';
