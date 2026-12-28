import { Injectable } from '@nestjs/common';
import {
  BotPlugin,
  BotPluginContext,
  BotPluginMenuEntry,
} from '../bot-plugin.interface.js';

/** Exact triggers: the slash command is canonical, `ping` stays an alias. */
const TRIGGERS = ['/ping', 'ping'];

/** Echo plugin: replies "pong" to a "ping" or "/ping" message. */
@Injectable()
export class PingPongPlugin implements BotPlugin {
  readonly name = 'ping-pong';

  readonly menu: BotPluginMenuEntry = {
    title: { en: 'Ping-Pong', ru: 'Пинг-понг' },
    open: ({ user }) => this.handle({ user, content: '/ping', kind: 'TEXT' }),
  };

  canHandle(content: string): boolean {
    return TRIGGERS.includes(content.trim().toLowerCase());
  }

  handle(_context: BotPluginContext): string {
    return 'pong';
  }
}
