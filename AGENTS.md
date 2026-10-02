# Project Architecture Rules

- Native splash auto-hide stays disabled; React releases the solid native shield only after its matching splash surface paints, preventing cold-start flashes.