"use client";

import { createContext, useContext } from "react";

/** Whether the diorama renders its night mood (cool moonlight, warm windows,
 *  active lighthouse beam). Default false = day. Provided by WorldScene. */
export const NightContext = createContext(false);
export const useNight = () => useContext(NightContext);
