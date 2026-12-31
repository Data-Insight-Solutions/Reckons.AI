import { mount } from 'svelte';
import { wake } from './files';
import Game from '../../../routes/soccer/+page.svelte';
wake(); mount(Game, { target: document.body });
