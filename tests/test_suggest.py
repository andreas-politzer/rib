from rib import suggest


def test_did_you_mean_finds_the_well_known_package():
    assert suggest.did_you_mean("lightgbn") == ["lightgbm"]
    assert suggest.did_you_mean("xgbost") == ["xgboost"]
    assert suggest.did_you_mean("scikitlearn") == ["scikit-learn"]
    assert suggest.did_you_mean("kuchen") == []


def test_a_known_name_needs_no_hint():
    assert suggest.did_you_mean("Scikit_Learn") == []


def test_complete_needs_three_letters_and_keeps_the_download_order():
    assert suggest.complete("li") == []
    hits = suggest.complete("xgb")
    assert hits[0] == "xgboost"
    assert suggest.complete("Scikit_")[0] == "scikit-learn"
    assert len(suggest.complete("pa")) == 0
    assert len(suggest.complete("pan")) <= suggest.MAX_SUGGESTIONS


def test_requirement_name():
    assert suggest.requirement_name("uvicorn[standard]>=0.30") == "uvicorn"
    assert suggest.requirement_name("rich>=13") == "rich"
