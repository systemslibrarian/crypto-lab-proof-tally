def recover(oracle) -> int:
    info = oracle.info()
    target = info["target"]
    print("people:", info["people"])
    print("find the value of:", target)

    # The full total: the exact total of all twelve values, in units of $5,000.
    full = oracle.exact_total()
    print("full total:", full)

    # TODO: you may ask for one more exact total in this game. With a name between the
    # parentheses you get a replaced total: this person's value is replaced by zero.
    # For now this returns the full total, which is not the value of one person.
    return full
