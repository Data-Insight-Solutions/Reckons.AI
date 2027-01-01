import { mount } from 'svelte';
import { wake } from './files';
import Game from '../../../routes/claw/+page.svelte';
wake(); mount(Game, { target: document.body });
