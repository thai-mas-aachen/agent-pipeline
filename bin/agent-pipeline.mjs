#!/usr/bin/env node
// Installer of the agentic pipeline: sets up, updates or shows the state of
// the git repository in the current folder. Usage: npx github:thai-mas-aachen/agent-pipeline
import { main } from '../lib/installer.mjs';

process.exitCode = await main(process.argv.slice(2));
