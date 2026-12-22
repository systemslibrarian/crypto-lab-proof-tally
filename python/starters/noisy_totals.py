def recover(oracle) -> int:
    info = oracle.info()
    target = info["target"]
    print("find the value of:", target)
    print("it is one of:", info["possible_units"])

    # Five full totals of all twelve people. Each one has new noise.
    full = oracle.noisy_totals(5)
    print("noisy full totals:", full)

    # TODO: find out which of the two values the target has.
    # You may ask for 400 noisy totals in each game. oracle.noisy_totals(5, "Avery")
    # gives five replaced totals: Avery's value is replaced by zero, and the noise is new.
    # For now this always answers 0, which is right in about half of the games.
    return 0
