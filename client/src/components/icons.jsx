const P = {
  home: <path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10" />,
  users: <><circle cx="9" cy="8" r="3.2" /><path d="M3 19c.5-3.2 3-5 6-5s5.500 1.800 6 5" /><circle cx="17" cy="9" r="2.4" /><path d="M16.500 14.200c2.400.2 4 1.800 4.500 4.800" /></>,
  calendar: <><rect x="3.500" y="5" width="17" height="15.500" rx="2.500" /><path d="M3.500 10h17M8 3v4M16 3v4" /></>,
  drop: <path d="M12 3c3 4 6 7.200 6 11a6 6 0 0 1-12 0c0-3.800 3-7 6-11Z" />,
  bell: <path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15L6 16.500ZM10 20.500a2.200 2.200 0 0 0 4 0" />,
  user: <><circle cx="12" cy="8" r="3.800" /><path d="M4.500 20c.6-4 3.700-6 7.500-6s6.900 2 7.500 6" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800" /></>,
  logout: <path d="M10 4H5.500v16H10M15 8l4 4-4 4M19 12H9" />,
  heart: <path d="M12 20s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 7.300a4.300 4.300 0 0 1 7.500 2.500C19.500 15.400 12 20 12 20Z" />,
  search: <><circle cx="11" cy="11" r="6.500" /><path d="m16 16 4.500 4.500" /></>,
  chev: <path d="m9 5 7 7-7 7" />,
  hospital: <><path d="M4 20V6.500L12 3l8 3.500V20M2.500 20h19" /><path d="M12 9v5M9.500 11.500h5" /></>,
  list: <path d="M8 6.500h12M8 12h12M8 17.500h12M4 6.500h.01M4 12h.01M4 17.500h.01" />,
  plus: <path d="M12 5v14M5 12h14" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  pin: <><path d="M12 21s6.500-5.800 6.500-11A6.500 6.500 0 0 0 5.500 10C5.500 15.200 12 21 12 21Z" /><circle cx="12" cy="10" r="2.300" /></>,
  pulse: <path d="M3 12h4l2-5 4 10 2-5h6" />,
  check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
};

export function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {P[name]}
    </svg>
  );
}
