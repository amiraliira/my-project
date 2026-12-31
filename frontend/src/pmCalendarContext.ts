import {createContext} from 'react';

// Private workbook selections live only while the PM workspace is open.
export const PmCalendarContext = createContext<{
  input:unknown;
  setInput:(file:unknown)=>void;
}>({input:null,setInput:()=>{}});
