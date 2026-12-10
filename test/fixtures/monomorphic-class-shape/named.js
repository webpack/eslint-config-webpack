class Named {
	constructor() {
		this.fromNamed = 1;
	}
}

class Dotted {
	constructor() {
		this.fromDotted = 1;
	}
}

module.exports = { Named };
module.exports.Dotted = Dotted;
