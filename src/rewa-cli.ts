#!/usr/bin/env node
// REWA entry: the same dispatcher as `twinport` with the REWA commands added.
import { REWA } from "./product.js";
import { REWA_COMMANDS, runMain } from "./toolkit-cli.js";

runMain(REWA, REWA_COMMANDS);